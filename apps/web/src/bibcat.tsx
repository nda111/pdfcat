// bibcat (https://github.com/nda111/bibcat), the reference manager of the same family: works handed to it by its address, #add=<what> (one
// work as CSL-JSON, or several as an array of them), which it adds, once it's asked there, to the library open there: the browser's own, or
// a bibcat server's account it's signed in to. Its address is the user's to say (their own server's, say); what's handed is in the part
// after #, which no server is sent. Once they're added, it says so to the window that opened it (this one), which says so too.
import { Button } from '@pdfcat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@pdfcat/ui/components/dialog'
import { Input } from '@pdfcat/ui/components/input'
import { cn } from 'cn'
import { useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { t } from './i18n'
import { BibcatIcon } from './icons'
import type { OpenDocument } from './documents'
import type { Work } from './references/bibtex'
import { seenIn } from './references/paper'

export const BIBCAT = 'https://bibcat.ghyeok.com/'
const KEY = 'pdfcat:bibcat'
/** One the user gave here: it's that, whatever else */
const given = () => { try { return localStorage.getItem(KEY) || '' } catch { return '' } }

// bibcat's extension, if it's there, tells this page where its bibcat is (its own setting: a server of one's own, say), unasked as the page
// is loaded and again when it's asked; only from this page itself, as an extension's script in it says it. That's where works go then.
type Told = { address: string; version: string }
/** bibcat's extension in the Chrome Web Store: none yet (see bibcat's .claude/tasks/10_family.md) */
const BIBCAT_EXTENSION = ''
const ASKED = 'pdfcat bibcat?'
let told: Told | null = null
const listeners = new Set<() => void>()
if (typeof window !== 'undefined') {
  const heard = (address: unknown, version: unknown) => {
    if (typeof address !== 'string') return
    try { told = { address: tidy(address), version: String(version ?? '') } } catch { return }
    listeners.forEach((l) => l())
  }
  window.addEventListener('message', (e: MessageEvent<{ source?: string; type?: string; from?: string; id?: unknown; address?: unknown; version?: unknown; answer?: { app?: string; address?: unknown; version?: unknown } }>) => {
    if (e.source !== window || e.origin !== location.origin) return
    if (e.data?.source === 'bibcat-ext' && e.data.type === 'bibcat') heard(e.data.address, e.data.version)
    // (the CSW Studio family's way, through its bridge, at an address the user has linked in bibcat's extension)
    else if (e.data?.source === 'csw-family' && e.data.from === 'bibcat' && e.data.id === ASKED && e.data.answer?.app === 'bibcat') heard(e.data.answer.address, e.data.answer.version)
  })
  window.postMessage({ source: 'pdfcat', type: 'bibcat?' }, location.origin)
  window.postMessage({ source: 'csw-family', to: 'bibcat', id: ASKED, message: { type: 'hello' } }, location.origin)
  // (and straight, at *.ghyeok.com, if its ID is known: the store's, once there is one, or one built to be tried)
  const id = (() => { try { return localStorage.getItem('pdfcat:ext-id:bibcat') || BIBCAT_EXTENSION } catch { return BIBCAT_EXTENSION } })()
  const runtime = (globalThis as { chrome?: { runtime?: { sendMessage?: (id: string, m: object, done: (a?: { app?: string; address?: unknown; version?: unknown }) => void) => void; lastError?: unknown } } }).chrome?.runtime
  if (id && runtime?.sendMessage) try { runtime.sendMessage(id, { type: 'hello' }, (a) => { void runtime.lastError; if (a?.app === 'bibcat') heard(a.address, a.version) }) } catch { /* not that one */ }
}
/** bibcat's extension, and where its bibcat is; null: it isn't there (or hasn't said so yet) */
export const useBibcatExtension = () => useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l) }, () => told)
/** Where works go: the address given here; else the one bibcat's extension uses; else bibcat.ghyeok.com */
const kept = () => given() || told?.address || BIBCAT
/** What's kept, as an address with its last / (one without https:// is taken to be one) */
const tidy = (address: string) => { const a = address.trim(); const url = new URL(/^https?:\/\//i.test(a) ? a : `https://${a}`); return url.origin + url.pathname.replace(/\/?$/, '/') }

const CSL_TYPES: Record<Work['kind'], string> = { journal: 'article-journal', conference: 'paper-conference', book: 'book', thesis: 'thesis', report: 'report', arxiv: 'article', preprint: 'article', data: 'dataset', software: 'software', web: 'webpage', other: 'document' }
/** One work as CSL-JSON, for what has nothing bibcat could look it up by */
export function cslOf(work: Work) {
  const year = Number(work.year)
  return {
    type: CSL_TYPES[work.kind], title: work.title,
    author: work.authors.map((a) => (a.includes(',') ? { family: a.split(',')[0]!.trim(), given: a.split(',').slice(1).join(',').trim() } : { literal: a })),
    ...(year && { issued: { 'date-parts': [[year]] } }), ...(work.venue && { 'container-title': work.venue }), ...(work.doi && { DOI: work.doi }),
    ...(work.arxiv && { number: `arXiv:${work.arxiv}`, URL: `https://arxiv.org/abs/${work.arxiv}` }), ...(!work.arxiv && work.url && { URL: work.url }),
  }
}

/**
 * Hands works to bibcat, in a tab of its own (the same one each time: what's added there goes on being added), each as it's known (bibcat
 * fills in what it can by a DOI). Not with noopener: it's the window that opened it that bibcat tells how many it added.
 */
export function toBibcat(works: Work[]) {
  const some = works.filter((w) => w.title || w.doi || w.arxiv)
  if (!some.length) return void toast.error(t('bibcatNothing'))
  const what = JSON.stringify(some.length === 1 ? cslOf(some[0]!) : some.map(cslOf))
  window.open(`${kept()}#add=${encodeURIComponent(what)}`, 'bibcat')
}
/** The paper itself, as it says of itself (bibcat looks it up by its DOI, if it has one) */
export async function paperToBibcat(doc: OpenDocument) {
  try { toBibcat([await seenIn(doc)]) } catch (e) { console.error(e); toast.error(t('bibcatNothing')) }
}
// (bibcat, where it's said to be, telling how many it added; nowhere else)
if (typeof window !== 'undefined') window.addEventListener('message', (e: MessageEvent<{ source?: string; type?: string; n?: number }>) => {
  let from = ''
  try { from = new URL(kept()).origin } catch { return }
  if (e.origin !== from || e.data?.source !== 'bibcat' || e.data.type !== 'added') return
  const n = Number(e.data.n) || 0
  if (n > 0) toast.success(t('bibcatAdded', { n: String(n) }))
})

/** Where bibcat is: bibcat.ghyeok.com, or a server of the user's own */
export function BibcatAddress({ open, onClose }: { open: boolean; onClose: () => void }) {
  const extension = useBibcatExtension(), [draft, setDraft] = useState(kept), [wrong, setWrong] = useState(false)
  // (as the extension has it, or nothing given: it's the extension's, and follows it when that changes)
  const save = () => {
    try {
      const to = draft.trim() ? tidy(draft) : ''
      try { if (!to || (extension ? to === extension.address : to === BIBCAT)) localStorage.removeItem(KEY); else localStorage.setItem(KEY, to) } catch { /* not kept */ }
      onClose()
    } catch { setWrong(true) }
  }
  return (
    <Dialog open={open} onOpenChange={(now) => { if (now) { setDraft(kept()); setWrong(false) } else onClose() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader><DialogTitle>{t('bibcatWhere')}</DialogTitle><DialogDescription className="leading-relaxed break-keep">{t('bibcatWhereText')}</DialogDescription></DialogHeader>
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save() }}>
          <Input aria-label={t('bibcatWhere')} aria-invalid={wrong || undefined} value={draft} placeholder={BIBCAT} onChange={(e) => { setDraft(e.target.value); setWrong(false) }} />
          {wrong && <p className="text-destructive text-xs">{t('bibcatWrong')}</p>}
          {extension && <p data-bibcat-extension className="text-muted-foreground text-xs leading-relaxed break-all">{t('bibcatExtension', { address: extension.address })}</p>}
          <DialogFooter className="mt-2"><Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => setDraft(extension?.address ?? BIBCAT)}>{extension ? t('bibcatFollow') : t('bibcatDefault')}</Button><Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button><Button type="submit">{t('save')}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The button: to bibcat, and beside it where that is */
export function BibcatButton({ works, size = 'default', className }: { works: () => Work[] | Promise<Work[]>; size?: 'default' | 'sm'; className?: string }) {
  const [where, setWhere] = useState(false)
  return (
    <span className={cn('inline-flex', className)}>
      <Button variant="outline" size={size} className="grow rounded-r-none" title={t('bibcatText')} onClick={() => void Promise.resolve(works()).then(toBibcat, (e) => { console.error(e); toast.error(t('bibcatNothing')) })}><BibcatIcon /> {t('bibcatAdd')}</Button>
      <Button variant="outline" size={size === 'sm' ? 'icon-sm' : 'icon'} className="-ml-px rounded-l-none" aria-label={t('bibcatWhere')} title={t('bibcatWhere')} onClick={() => setWhere(true)}>…</Button>
      <BibcatAddress open={where} onClose={() => setWhere(false)} />
    </span>
  )
}

// bibcat (https://github.com/nda111/bibcat), the reference manager of the same family (CSW Studio). Works go to it the first way there
// is (corecat's family.find): through the user's server, to bibcat there or a bibcat page of the account's; to a bibcat tab open in
// this browser; or to bibcat's extension. They're asked to `add` them, as CSL-JSON, and say how many they added.
// None of those: bibcat's page itself, in a tab of its own, with the works in its address after #add= (which no server is sent): it adds
// them to the library open there, and tells the window that opened it (this one) how many.
import { appOrigin, family, type Peer } from '@corecat/client'
import { Button } from '@corecat/ui/components/button'
import { cn } from 'cn'
import { toast } from 'sonner'
import { t } from './i18n'
import { BibcatIcon } from './icons'
import { hubOrigin, onConn, startHub, state } from './hub'
import type { OpenDocument } from './documents'
import type { Work } from './references/bibtex'
import { seenIn } from './references/paper'

/** bibcat's page: bibcat.ghyeok.com, or bibcat at the server's own site this page is at */
let bibcatAt = 'https://bibcat.ghyeok.com'
// (asked of the site only where there may be one: hub.ts's hubOrigin says none at localhost itself)
void hubOrigin().then((h) => (h && !['localhost', '127.0.0.1'].includes(location.hostname) ? appOrigin('bibcat') : null)).then((at) => { if (at) bibcatAt = at }, () => {})
/** bibcat, found ahead (a click mustn't wait long for it: the tab opened for it has to be opened while the click is still fresh) */
let peer: Promise<Peer | null> = Promise.resolve(null)
// (after the hub's put in as this page has it: family.find would put in the default one)
// (no hub here (localhost itself, web only): not asked, as family.find would put in one of its own choosing)
const look = () => { peer = startHub().then((c) => (c.hub.hub ? family.find('bibcat') : null)).then((p) => (p && (!p.caps || p.caps.includes('add')) ? p : null), () => null) }
if (typeof window !== 'undefined') { look(); onConn(() => { const s = conn(); if (s !== seen) { seen = s; look() } }) }
let seen = ''
/** What bibcat's place depends on: the hub, and the server and account (when they change, it's looked for again) */
const conn = () => { const { hub } = state(); return `${hub.hub} ${hub.server ?? ''} ${hub.user?.id ?? ''}` }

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

/** What bibcat did with `sent` works, `added` of them new: none new is no failure, they're there already */
function sayAdded(added: number, sent: number) {
  if (added <= 0) return void toast.info(t(sent > 1 ? 'bibcatAllThere' : 'bibcatThere', { n: String(sent) }))
  if (added < sent) return void toast.success(t('bibcatSomeThere', { n: String(added), m: String(sent - added) }))
  toast.success(t('bibcatAdded', { n: String(added) }))
}
/** How many were last handed to bibcat's page (it tells only how many it added) */
let sentToPage = 0

/** Hands works to bibcat, each as it's known (bibcat fills in what it can by a DOI) */
export async function toBibcat(works: Work[]) {
  const some = works.filter((w) => w.title || w.doi || w.arxiv)
  if (!some.length) return void toast.error(t('bibcatNothing'))
  const csl = some.map(cslOf), there = await Promise.race([peer, new Promise<null>((done) => setTimeout(() => done(null), 400))])
  if (there) {
    try {
      const said = await there.ask('add', { works: csl }) as { ok?: boolean; added?: number } | null
      if (said?.ok !== false) return sayAdded(said?.added ?? some.length, some.length)
    } catch (e) { console.warn('bibcat did not take them:', e) }
  }
  // (its page: the same tab each time, so what's added there goes on being added. Not with noopener: it tells this window how many)
  sentToPage = csl.length
  window.open(`${bibcatAt}/#add=${encodeURIComponent(JSON.stringify(csl.length === 1 ? csl[0] : csl))}`, 'bibcat')
}
/** The paper itself, as it says of itself (bibcat looks it up by its DOI, if it has one) */
export async function paperToBibcat(doc: OpenDocument) {
  try { toBibcat([await seenIn(doc)]) } catch (e) { console.error(e); toast.error(t('bibcatNothing')) }
}
// (bibcat, where it's said to be, telling how many it added; nowhere else)
if (typeof window !== 'undefined') window.addEventListener('message', (e: MessageEvent<{ source?: string; type?: string; n?: number }>) => {
  if (e.origin !== bibcatAt || e.data?.source !== 'bibcat' || e.data.type !== 'added') return
  const n = Math.max(0, Number(e.data.n) || 0)
  sayAdded(n, Math.max(n, sentToPage || 1))
})

/** The button: to bibcat */
export function BibcatButton({ works, size = 'default', className }: { works: () => Work[] | Promise<Work[]>; size?: 'default' | 'sm'; className?: string }) {
  return (
    <Button variant="outline" size={size} className={cn(className)} title={t('bibcatText')} onClick={() => void Promise.resolve(works()).then(toBibcat, (e) => { console.error(e); toast.error(t('bibcatNothing')) })}><BibcatIcon /> {t('bibcatAdd')}</Button>
  )
}

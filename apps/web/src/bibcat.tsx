// bibcat (https://github.com/nda111/bibcat), the reference manager of the same family (CSW Studio). Works go to it the first way there
// is (corecat's family.find): through the user's server, to bibcat there or a bibcat page of the account's; to a bibcat tab open in
// this browser; or to bibcat's extension. They're asked to `add` them, as CSL-JSON, and say how many they added.
// Which of its collections they go to is asked here first (BibcatPlace.tsx), of those it says it has (`collections`). What's asked reaches
// every bibcat page the account has open, and each does it: so each press has a key of its own, which bibcat makes the works' ids from, and
// they become one. That's `add-once` (bibcat 2.3). Never `add`: a page still running
// an older bibcat, open since before it was updated, answers that too, and adds them again with ids of its own.
// None of those: bibcat's page itself, in a tab of its own, with the works in its address after #add= (which no server is sent): it asks
// where, adds them to the library open there, and tells the window that opened it (this one) how many.
import { appOrigin, family, type Peer } from '@corecat/client'
import { Button } from '@corecat/ui/components/button'
import { cn } from 'cn'
import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { t } from './i18n'
import { BibcatIcon } from './icons'
import { hubOrigin, onConn, startHub, state } from './hub'
import type { OpenDocument } from './documents'
import type { Work } from './references/bibtex'
import { goes, inMyFiles, pdfOf, savedFile, type FileTold, type Pdf } from './paper-pdf'
import { nameParts } from './references/names'
import { seenIn } from './references/paper'

/** bibcat's page: bibcat.ghyeok.com, or bibcat at the server's own site this page is at */
let bibcatAt = 'https://bibcat.ghyeok.com'
// (asked of the site only where there may be one: hub.ts's hubOrigin says none at localhost itself)
void hubOrigin().then((h) => (h && !['localhost', '127.0.0.1'].includes(location.hostname) ? appOrigin('bibcat') : null)).then((at) => { if (at) bibcatAt = at }, () => {})
/** bibcat, found ahead (a click mustn't wait long for it: the tab opened for it has to be opened while the click is still fresh) */
let peer: Promise<Peer | null> = Promise.resolve(null)
// (after the hub's put in as this page has it: family.find would put in the default one)
// (no hub here (localhost itself, web only): not asked, as family.find would put in one of its own choosing)
const look = () => { peer = startHub().then((c) => (c.hub.hub ? family.find('bibcat') : null)).then((p) => (p && (!p.caps || ['add-once', 'collections'].every((c) => p.caps!.includes(c))) ? p : null), () => null) }
// (another account's collections aren't these: where they go is asked again)
if (typeof window !== 'undefined') { look(); onConn(() => { const s = conn(); if (s !== seen) { seen = s; known = null; closePlace(); look() } }) }
let seen = ''
/** What bibcat's place depends on: the hub, and the server and account (when they change, it's looked for again) */
const conn = () => { const { hub } = state(); return `${hub.hub} ${hub.server ?? ''} ${hub.user?.id ?? ''}` }

const CSL_TYPES: Record<Work['kind'], string> = { journal: 'article-journal', conference: 'paper-conference', book: 'book', thesis: 'thesis', report: 'report', arxiv: 'article', preprint: 'article', data: 'dataset', software: 'software', web: 'webpage', other: 'document' }
/** (names that aren't a person's; its family name with what's of it: names.ts) */
const GROUP = /\b(?:team|group|consortium|collaboration|university|institute|laborator(?:y|ies)|labs?|inc|ltd|corporation|company|project|committee|council|organi[sz]ation|association|society|cent(?:er|re)|department|ministry|foundation|research|authors)\b/i
/** A name as CSL has it: given and family apart where that can be told, else as it's written */
export function cslName(name: string) {
  if (name.includes(',')) return { family: name.split(',')[0]!.trim(), given: name.split(',').slice(1).join(',').trim() }
  const { given, family, suffix } = nameParts(name), parts = name.trim().split(/\s+/)
  if (!given || parts.length > 7 || GROUP.test(name) || /[\d@]|[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(name)) return { literal: name.trim() }
  return { family, given, ...(suffix && { suffix }) }
}
/** One work as CSL-JSON: its numbers, for bibcat to look it up by, and what's known of it here. A title that's a guess is said to be one */
export function cslOf(work: Work) {
  const year = Number(work.year)
  return {
    type: CSL_TYPES[work.kind], title: work.title,
    author: work.authors.map(cslName),
    ...(work.guessed && { custom: { guessed: ['title'] } }),
    ...(year && { issued: { 'date-parts': [[year]] } }), ...(work.venue && { 'container-title': work.venue }), ...(work.doi && { DOI: work.doi }),
    ...(work.arxiv && { number: `arXiv:${work.arxiv}`, URL: `https://arxiv.org/abs/${work.arxiv}` }), ...(!work.arxiv && work.url && { URL: work.url }),
  }
}

/** What bibcat did with `sent` works, `added` of them new: none new is no failure, they're there already (`filed`: put in the collections
 *  chosen all the same) */
function sayAdded(added: number, sent: number, filed = false) {
  const more = filed ? { description: t('bibcatFiled') } : undefined
  if (added <= 0) return void toast.info(t(sent > 1 ? 'bibcatAllThere' : 'bibcatThere', { n: String(sent) }), more)
  if (added < sent) return void toast.success(t('bibcatSomeThere', { n: String(added), m: String(sent - added) }), more)
  toast.success(t('bibcatAdded', { n: String(added) }))
}
/** How many were last handed to bibcat's page (it tells only how many it added) */
let sentToPage = 0

// ---- its collections, and where the works go
/** A collection of bibcat's; `shared`: how many are in it, with oneself, when others are */
export type Place = { id: string; name: string; parent: string | null; shared?: number }
type Part = { /** (null: it couldn't be put in the person's files) */ file?: FileTold | null; /** the document made that file, once the dialog is out of the way */ link?: () => void; works: ReturnType<typeof cslOf>[]; /** bibcat makes the works' ids from it: sent again with it, they're the same works */ key: string; said?: { added: number } }
/** Works waiting to be told where. `gone`: no bibcat answers any more, nothing was sent; `failed`: sent, and it isn't known whether they came */
export type Asking = { id: string; title: string; n: number; places: Place[]; parts: Part[]; /** the PDF of the one work, when it's the paper open here */ pdf?: Pdf; where?: { into: string[]; made: Place[] }; step: 'choose' | 'sending' | 'gone' | 'failed'; /** failed as nothing answered: the pages open may be older ones */ silent?: boolean }
let asking: Asking | null = null, known: Place[] | null = null, looking: Promise<Place[] | null> | null = null, pressing = false
const watching = new Set<() => void>()
const setAsking = (a: Asking | null) => { asking = a; for (const f of watching) f() }
const change = (id: string, patch: Partial<Asking>) => { if (asking?.id === id) setAsking({ ...asking, ...patch }) }
export const usePlace = () => useSyncExternalStore((f) => { watching.add(f); return () => { watching.delete(f) } }, () => asking)
export const closePlace = () => { if (asking) setAsking(null) }

/** bibcat's collections, asked of it ahead of their being needed (the click that adds mustn't wait for them); null: no bibcat answers */
export function askPlaces(): Promise<Place[] | null> {
  return (looking ??= (async () => {
    const of = peer, there = await of
    let places: Place[] | null = null
    if (there) try {
      const said = await there.ask('collections', {}, 5000) as { collections?: Place[] } | null
      if (Array.isArray(said?.collections)) places = said.collections.filter((c) => typeof c?.id === 'string' && typeof c.name === 'string')
    } catch { /* none open, or an older one */ }
    if (of !== peer) return null // (another account meanwhile)
    return (known = places)
  })().finally(() => { looking = null }))
}

// (what bibcat takes at once, and what the server's bus carries in one message: 500 works, 256 KB)
const MOST = 400, MOST_BYTES = 180 * 1024
function inParts(csl: Part['works']): Part[] {
  const out: Part[] = [], size = new TextEncoder()
  let bytes = Infinity
  for (const work of csl) {
    const b = size.encode(JSON.stringify(work)).length + 1
    if (bytes + b > MOST_BYTES || out.at(-1)!.works.length >= MOST) { out.push({ works: [], key: crypto.randomUUID() }); bytes = 0 }
    out.at(-1)!.works.push(work); bytes += b
  }
  return out
}

/** Hands works to bibcat, each as it's known (bibcat fills in what it can by a DOI), asking where first. `of`: the document the one work is, whose
 *  PDF goes with it */
export async function toBibcat(works: Work[], of?: OpenDocument) {
  const csl = works.filter((w) => w.title || w.doi || w.arxiv).map(cslOf)
  if (!csl.length) return void toast.error(t('bibcatNothing'))
  if (pressing || asking) return
  pressing = true
  const pdf = of && csl.length === 1 ? pdfOf(of) : undefined
  try {
    // (no server to put the PDF on: bibcat's page, which asks this one for it)
    if (goes(pdf) && !state().hub.server) return openPage(csl, pdf)
    // (as they were when last asked, shown at once, and put right as it answers; never asked: not waited for long, or a tab couldn't be opened)
    const now = askPlaces(), places = known ?? await Promise.race([now, new Promise<null>((done) => setTimeout(() => done(null), 1200))])
    if (!places) return openPage(csl, pdf)
    const id = crypto.randomUUID()
    setAsking({ id, title: csl.length === 1 ? csl[0]!.title : '', n: csl.length, pdf, places, parts: inParts(csl), step: 'choose' })
    void now.then((p) => { if (asking?.step === 'choose') change(id, p ? { places: p } : { step: 'gone' }) })
  } finally { pressing = false }
}

/** Sends them where they're to go; again, with the same keys, to the same place (`where` left out) */
export async function sendTo(id: string, where = asking?.where) {
  const a = asking
  if (a?.id !== id || a.step === 'sending' || !where) return
  change(id, { step: 'sending', where })
  // (there now, whether or not bibcat took the paper: shown as the dialog has gone, so it's seen fading in)
  const link = (after = 0) => { const fn = a.parts[0]!.link; a.parts[0]!.link = undefined; if (fn) setTimeout(fn, after) }
  const failed = (step: 'gone' | 'failed', silent = false) => { link(); if (asking?.id === id) change(id, { step, silent }); else toast.error(t(step === 'gone' ? 'bibcatNone' : silent ? 'toSilent' : 'toFailed')) }
  // (sent before: it may have come, whatever's said now)
  let sent = a.step === 'failed'
  const there = await peer
  if (!there) return failed(sent ? 'failed' : 'gone')
  // (its PDF first, so bibcat is told which file it is; not to be had there, the paper goes without it. Once settled, the same each time)
  const first = a.parts[0]!
  if (goes(a.pdf) && first.file === undefined) await inMyFiles(a.pdf, 0).then(({ file, link }) => { first.file = file; first.link = link }, (e) => { console.warn('its PDF was not put there:', e); first.file = null })
  for (const part of a.parts) {
    for (let n = 1; !part.said; n++) {
      try {
        const said = await there.ask('add-once', { works: part.works, key: part.key, ...where, ...(part.file && { files: [part.file] }) }) as { ok?: boolean; added?: number } | null
        if (said?.ok === false) throw new Error('bibcat said no')
        part.said = { added: said?.added ?? part.works.length }
        sent = true
      } catch (e) {
        console.warn('bibcat did not take them:', e)
        const why = (e as { reason?: string }).reason
        if (why === 'nobody' && !sent) return failed('gone')
        sent = true
        if (why === 'refused' || n > 1) return failed('failed', why === 'timeout') // (no answer in time, or the connection lost: once more by itself)
      }
    }
  }
  if (asking?.id === id) setAsking(null)
  link(250)
  sayAdded(a.parts.reduce((all, p) => all + p.said!.added, 0), a.n, where.into.length > 0)
  if (first.file === null) toast.error(t('pdfFailed'))
}

/** bibcat's page with the works in its address: it asks where there. (The same tab each time, so what's added there goes on being added.
 *  Not with noopener: it tells this window how many) */
function openPage(csl: Part['works'], pdf?: Pdf) {
  sentToPage = csl.length
  const one = csl[0]!, what = csl.length > 1 ? csl : goes(pdf) ? { ...one, custom: { ...one.custom, file: { name: pdf.name, ...(pdf.size && { size: pdf.size }) } } } : one
  const page = window.open(`${bibcatAt}/#add=${encodeURIComponent(JSON.stringify(what))}`, 'bibcat')
  handing = goes(pdf) ? { page, pdf } : null
  if (pdf && !goes(pdf)) toast.info(t(pdf.state === 'locked' ? 'pdfLocked' : 'pdfUnsaved'))
}
/** The PDF of the work last handed to bibcat's page, for it to ask for once the person has added it there */
let handing: { page: Window | null; pdf: Pdf } | null = null
/** From the dialog: its page with those works (none was sent); null: its page as it is, to see whether they came */
/** One reference in bibcat's page (bibcat 2.4: `#item=<id>`, the id its find tool gives), in the tab bibcat's opened in */
export const openInBibcat = (item: string) => void window.open(`${bibcatAt}/#item=${encodeURIComponent(item)}`, 'bibcat')
export function openBibcat(id: string | null) {
  if (id === null) return void window.open(bibcatAt, 'bibcat')
  const a = asking
  if (a?.id !== id) return
  setAsking(null)
  openPage(a.parts.flatMap((p) => p.works), a.pdf)
}
/** The paper itself, as it says of itself (bibcat looks it up by its DOI, if it has one) */
export async function paperToBibcat(doc: OpenDocument) {
  try { await toBibcat([await seenIn(doc)], doc) } catch (e) { console.error(e); toast.error(t('bibcatNothing')) }
}
/** bibcat's related works for the paper, in its page (the tab works are handed to, brought forward): looked up there, not added. Not on
 *  the bus, which may find a bibcat on another computer, or one with no window to bring forward */
export async function relatedInBibcat(doc: OpenDocument) {
  try {
    const work = await seenIn(doc)
    if (!work.title && !work.doi && !work.arxiv) return void toast.error(t('bibcatUnknown'))
    window.open(`${bibcatAt}/#related=${encodeURIComponent(JSON.stringify(cslOf(work)))}`, 'bibcat')
  } catch (e) { console.error(e); toast.error(t('bibcatUnknown')) }
}
// (bibcat, where it's said to be, telling how many it added; nowhere else)
if (typeof window !== 'undefined') window.addEventListener('message', (e: MessageEvent<{ source?: string; type?: string; n?: number; work?: number }>) => {
  if (e.origin !== bibcatAt || e.data?.source !== 'bibcat') return
  if (e.data.type === 'want-file' && handing && e.data.work === 0 && e.source && e.source === handing.page) {
    // (to that page alone, at bibcat's address)
    const { page, pdf } = handing
    return void savedFile(pdf).then((data) => page!.postMessage({ source: 'pdfcat', type: 'file', work: 0, name: pdf.name, data }, bibcatAt), (x) => console.error(x))
  }
  if (e.data.type !== 'added') return
  const n = Math.max(0, Number(e.data.n) || 0)
  sayAdded(n, Math.max(n, sentToPage || 1))
})

/** The button: to bibcat */
export function BibcatButton({ works, of, size = 'default', className }: { works: () => Work[] | Promise<Work[]>; /** the document the work is: its PDF goes with it */ of?: OpenDocument; size?: 'default' | 'sm'; className?: string }) {
  return (
    <Button variant="outline" size={size} className={cn(className)} title={t('bibcatText')} onClick={() => void Promise.resolve(works()).then((some) => toBibcat(some, of), (e) => { console.error(e); toast.error(t('bibcatNothing')) })}><BibcatIcon /> {t('bibcatAdd')}</Button>
  )
}
